// Tài khoản: sign in with the device code (the code is shown here and confirmed in the browser), the email, this computer,
// the seats and swaps the account has, and Gỡ máy này. A hidden "Nhập mã máy" field takes a seat key typed in.
import { h, icon } from './dom.ts'
import { callout, card, chip, field, input, pageHead, stat } from './parts.ts'
import { ui } from './state.ts'
import { activateKey, askRelease, cancelSignIn, openExternal, releaseThisComputer, signIn } from './store-actions.ts'

const STATUS: Record<string, [string, string]> = {
  active: ['Đã đăng nhập', 'success'],
  offline: ['Ngoại tuyến (giấy phép cũ còn dùng được)', 'warning'],
  released: ['Máy này đã bị gỡ khỏi tài khoản', 'danger'],
  signed_out: ['Chưa đăng nhập', 'neutral'],
}

function signInCard(): HTMLElement {
  const l = ui.license!
  const flow = l.signIn
  if (flow && flow.phase === 'waiting') {
    return card(
      'lock',
      'Xác nhận trên trình duyệt',
      'Mở trang xác nhận, đăng nhập bằng email của tổ chức và nhập mã này.',
      h('p', { class: 'user-code', 'aria-label': 'Mã xác nhận' }, flow.userCode),
      h(
        'div',
        { class: 'actions' },
        h('button', { class: 'btn btn-brand', onclick: () => openExternal(flow.verifyUrl) }, 'Mở trang xác nhận'),
        h('button', { class: 'btn btn-ghost', disabled: ui.busy, onclick: () => void cancelSignIn() }, 'Hủy'),
      ),
      h('p', { class: 'muted small' }, `Mã hết hạn lúc ${new Date(flow.expiresAt).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}. Trang này tự nhận khi bạn xác nhận xong.`),
    )
  }
  return card(
    'lock',
    'Đăng nhập',
    'Đăng nhập để mua, dùng thử và nhận bản cập nhật cho tổ chức.',
    flow ? callout(flow.phase === 'expired' ? 'warning' : 'danger', flow.phase === 'denied' ? 'Bạn đã từ chối' : flow.phase === 'expired' ? 'Mã đã hết hạn' : 'Không đăng nhập được', flow.message ?? 'Thử đăng nhập lại.') : null,
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy, onclick: () => void signIn() }, 'Đăng nhập')),
    h(
      'details',
      { class: 'key-entry', open: ui.keyDraft ? true : null },
      h('summary', { class: 'muted small' }, 'Nhập mã máy'),
      field('Mã máy', input('seat-key', ui.keyDraft, (v) => (ui.keyDraft = v), { autocomplete: 'off', spellcheck: 'false', placeholder: 'Dán mã máy được cấp' })),
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-ghost', disabled: ui.busy, onclick: () => void activateKey() }, 'Dùng mã này')),
    ),
  )
}

function accountCard(): HTMLElement {
  const l = ui.license!
  const seats = l.maxSeats !== null ? `${l.seatN ?? '?'} / ${l.maxSeats}` : (l.seatN ?? '—')
  return card(
    'user',
    l.email ?? 'Tài khoản',
    'Máy này đang dùng giấy phép của tài khoản trên.',
    h('div', { class: 'stats' }, stat('Máy này', l.machine ?? '—'), stat('Chỗ dùng', String(seats)), stat('Đổi máy mỗi tháng', l.swapLimit !== null ? `tối đa ${l.swapLimit} lần` : '—')),
    h('p', { class: 'muted small' }, 'Máy còn lại và số lần đổi máy xem ở trang tài khoản trên web.'),
    h(
      'div',
      { class: 'actions' },
      h('button', { class: 'btn btn-ghost', onclick: () => openExternal(l.accountUrl) }, icon('user', 14), 'Mở trang tài khoản'),
      ui.askRelease
        ? [h('span', { class: 'muted small' }, 'Gỡ máy này khỏi tài khoản? Bot đã cài sẽ dừng cho đến khi bạn đăng nhập lại.'), h('button', { class: 'btn btn-danger', disabled: ui.busy, onclick: () => void releaseThisComputer() }, 'Xác nhận gỡ'), h('button', { class: 'btn btn-ghost', onclick: () => askRelease(false) }, 'Hủy')]
        : h('button', { class: 'btn btn-danger', disabled: ui.busy, onclick: () => askRelease(true) }, 'Gỡ máy này'),
    ),
  )
}

export function accountView(): HTMLElement {
  const l = ui.license
  if (!l) return h('div', { class: 'scroll' }, h('div', { class: 'page' }, pageHead('Tài khoản', 'Giấy phép và thiết bị.'), h('p', { class: 'muted' }, 'Đang đọc…')))
  const [label, tone] = STATUS[l.status] ?? STATUS.signed_out!
  const signedIn = l.status === 'active' || l.status === 'offline'
  return h(
    'div',
    { class: 'scroll' },
    h(
      'div',
      { class: 'page' },
      pageHead('Tài khoản', 'Giấy phép và thiết bị.', l.open ? chip('Bản thử: không kiểm tra giấy phép', 'info') : chip(label, tone)),
      l.error ? callout('warning', 'Chưa xong', l.error) : null,
      l.open ? callout('info', 'Bản thử không cần giấy phép', 'Bản MauBots này chạy không kiểm tra giấy phép: mọi template đều dùng được.') : signedIn ? accountCard() : signInCard(),
    ),
  )
}
